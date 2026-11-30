/**
 * ختم مفرّغ: إزالة خلفية الصورة مجانًا على جهاز المستخدم (بدون مفتاح API وبدون كارت).
 * صفحة WebView بتحمّل transformers.js (مكتبة مفتوحة) + موديل MODNet (Apache-2.0) من CDN مجاني،
 * وبتشغّله جوه الصفحة. أول مرة بيتحمّل الموديل (~25 ميجا) وبعدها بيتخزّن في كاش المتصفح.
 * البروتوكول: التطبيق يبعت {t:"cut", id, data:<dataURL>} والصفحة ترد {t:"done", id, data:<PNG dataURL>} أو {t:"error", id, message}.
 */
export const CUTOUT_MODEL = "Xenova/modnet";
export const CUTOUT_MODEL2 = "briaai/RMBG-1.4";
export const CUTOUT_LIB = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.0.2";

export function buildCutoutHtml(): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:transparent">
<script type="module">
const post = (o) => { try { (window.ReactNativeWebView || window.parent).postMessage(JSON.stringify(o), window.ReactNativeWebView ? undefined : "*"); } catch (e) {} };
window.addEventListener("error", (e) => post({ t: "log", message: "error: " + (e && e.message) }));
window.addEventListener("unhandledrejection", (e) => post({ t: "log", message: "rejection: " + String((e && e.reason && e.reason.message) || (e && e.reason)) }));
const withTimeout = (p, ms, label) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(label + " timeout")), ms))]);
// بديل من غير نت ولا موديل: بنشيل الخلفية الأقرب للون الحواف (flood fill من الأطراف + حواف ناعمة).
async function fallbackCut(data) {
  const big = new Image(); big.src = data; await big.decode();
  const k = Math.min(1, 768 / Math.max(big.width, big.height));
  const w = Math.round(big.width * k), h = Math.round(big.height * k);
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const ctx = c.getContext("2d"); ctx.drawImage(big, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h), d = px.data;
  let r = 0, g = 0, b = 0, n = 0;
  const add = (x, y) => { const i = (y * w + x) * 4; r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; };
  for (let x = 0; x < w; x += 2) { add(x, 0); add(x, h - 1); }
  for (let y = 0; y < h; y += 2) { add(0, y); add(w - 1, y); }
  r /= n; g /= n; b /= n;
  const dist = (i) => Math.sqrt((d[i] - r) ** 2 + (d[i + 1] - g) ** 2 + (d[i + 2] - b) ** 2);
  const T1 = 38, T2 = 70;
  const seen = new Uint8Array(w * h), stack = [];
  const push = (x, y) => { if (x < 0 || y < 0 || x >= w || y >= h) return; const p = y * w + x; if (seen[p]) return; if (dist(p * 4) > T2) return; seen[p] = 1; stack.push(p); };
  for (let x = 0; x < w; x++) { push(x, 0); push(x, h - 1); }
  for (let y = 0; y < h; y++) { push(0, y); push(w - 1, y); }
  while (stack.length) { const p = stack.pop(), x = p % w, y = (p / w) | 0; push(x + 1, y); push(x - 1, y); push(x, y + 1); push(x, y - 1); }
  for (let p = 0; p < w * h; p++) { if (seen[p]) { const dd = dist(p * 4); d[p * 4 + 3] = dd <= T1 ? 0 : Math.round(255 * (dd - T1) / (T2 - T1)); } }
  ctx.putImageData(px, 0, 0);
  return c.toDataURL("image/png");
}
let lastProg = Date.now();
const MODELS = ["${CUTOUT_MODEL}", "${CUTOUT_MODEL2}"];
const loaders = {};
const idleGuard = (p) => new Promise((res, rej) => { const t0 = Date.now(); const iv = setInterval(() => { if (Date.now() - lastProg > 25000 || Date.now() - t0 > 150000) { clearInterval(iv); rej(new Error("model stalled")); } }, 1000); p.then((v) => { clearInterval(iv); res(v); }, (e) => { clearInterval(iv); rej(e); }); });
async function load(name) {
  const { AutoModel, AutoProcessor, RawImage, env } = await import("${CUTOUT_LIB}");
  env.allowLocalModels = false;
  const prog = { progress_callback: (p) => { lastProg = Date.now(); if (p && p.status === "progress") post({ t: "progress", pct: Math.round(p.progress || 0) }); } };
  if (name === MODELS[1]) {
    const model = await AutoModel.from_pretrained(name, Object.assign({ config: { model_type: "custom" } }, prog));
    const processor = await AutoProcessor.from_pretrained(name, { config: { do_normalize: true, do_pad: false, do_rescale: true, do_resize: true, image_mean: [0.5, 0.5, 0.5], feature_extractor_type: "ImageFeatureExtractor", image_std: [1, 1, 1], resample: 2, rescale_factor: 0.00392156862745098, size: { width: 1024, height: 1024 } } });
    return { model, processor, RawImage };
  }
  const model = await AutoModel.from_pretrained(name, Object.assign({ dtype: "fp32" }, prog));
  const processor = await AutoProcessor.from_pretrained(name);
  return { model, processor, RawImage };
}
async function runModel(name, data) {
  loaders[name] = loaders[name] || load(name); lastProg = Date.now();
  let loaded;
  try { loaded = await idleGuard(loaders[name]); } catch (e) { loaders[name] = null; throw e; }
  const { model, processor, RawImage } = loaded;
  const big = new Image(); big.src = data; await big.decode();
  const k = Math.min(1, 768 / Math.max(big.width, big.height));
  const sc = document.createElement("canvas"); sc.width = Math.round(big.width * k); sc.height = Math.round(big.height * k);
  sc.getContext("2d").drawImage(big, 0, 0, sc.width, sc.height);
  const small = sc.toDataURL("image/png");
  const image = await RawImage.fromURL(small);
  const { pixel_values } = await processor(image);
  const out = await model({ input: pixel_values });
  const output = out.output || out[Object.keys(out)[0]];
  const mask = await RawImage.fromTensor(output[0].mul(255).to("uint8")).resize(image.width, image.height);
  const c = document.createElement("canvas"); c.width = image.width; c.height = image.height;
  const ctx = c.getContext("2d");
  const img = new Image(); img.src = small; await img.decode();
  ctx.drawImage(img, 0, 0);
  const px = ctx.getImageData(0, 0, c.width, c.height);
  let on = 0;
  for (let i = 0; i < mask.data.length; i++) { px.data[i * 4 + 3] = mask.data[i]; if (mask.data[i] > 128) on++; }
  const frac = on / mask.data.length;
  if (frac < 0.02 || frac > 0.985) throw new Error("mask unusable " + frac.toFixed(3));
  ctx.putImageData(px, 0, 0);
  return c.toDataURL("image/png");
}
// سلسلة: موديل 1 ثم موديل 2 ثم الطريقة السريعة في الصفحة
async function cut(id, data) {
  post({ t: "progress", pct: 0 });
  for (const name of MODELS) {
    try { const r = await runModel(name, data); post({ t: "done", id, data: r, model: name }); return; }
    catch (e) { post({ t: "log", message: "model " + name + " failed: " + String((e && e.message) || e) }); }
  }
  try { post({ t: "done", id, data: await fallbackCut(data), fallback: true }); } catch (e2) { post({ t: "error", id, message: String((e2 && e2.message) || e2) }); }
}
const onMsg = (ev) => { try { const m = JSON.parse(typeof ev.data === "string" ? ev.data : ""); if (m.t === "cut") cut(m.id, m.data); } catch (e) {} };
window.addEventListener("message", onMsg); document.addEventListener("message", onMsg);
window.__cut = cut;
post({ t: "ready" });
</script></body></html>`;
}
