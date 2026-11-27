/**
 * ختم مفرّغ: إزالة خلفية الصورة مجانًا على جهاز المستخدم (بدون مفتاح API وبدون كارت).
 * صفحة WebView بتحمّل transformers.js (مكتبة مفتوحة) + موديل MODNet (Apache-2.0) من CDN مجاني،
 * وبتشغّله جوه الصفحة. أول مرة بيتحمّل الموديل (~25 ميجا) وبعدها بيتخزّن في كاش المتصفح.
 * البروتوكول: التطبيق يبعت {t:"cut", id, data:<dataURL>} والصفحة ترد {t:"done", id, data:<PNG dataURL>} أو {t:"error", id, message}.
 */
export const CUTOUT_MODEL = "Xenova/modnet";
export const CUTOUT_LIB = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.0.2";

export function buildCutoutHtml(): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:transparent">
<script type="module">
const post = (o) => { try { (window.ReactNativeWebView || window.parent).postMessage(JSON.stringify(o), window.ReactNativeWebView ? undefined : "*"); } catch (e) {} };
let ready = null;
async function load() {
  const { AutoModel, AutoProcessor, RawImage, env } = await import("${CUTOUT_LIB}");
  env.allowLocalModels = false;
  const model = await AutoModel.from_pretrained("${CUTOUT_MODEL}", { dtype: "fp32", progress_callback: (p) => { if (p && p.status === "progress") post({ t: "progress", pct: Math.round(p.progress || 0) }); } });
  const processor = await AutoProcessor.from_pretrained("${CUTOUT_MODEL}");
  return { model, processor, RawImage };
}
async function cut(id, data) {
  try {
    ready = ready || load();
    const { model, processor, RawImage } = await ready;
    const big = new Image(); big.src = data; await big.decode();
    const k = Math.min(1, 768 / Math.max(big.width, big.height));
    const sc = document.createElement("canvas"); sc.width = Math.round(big.width * k); sc.height = Math.round(big.height * k);
    sc.getContext("2d").drawImage(big, 0, 0, sc.width, sc.height);
    data = sc.toDataURL("image/png");
    const image = await RawImage.fromURL(data);
    const { pixel_values } = await processor(image);
    const { output } = await model({ input: pixel_values });
    const mask = await RawImage.fromTensor(output[0].mul(255).to("uint8")).resize(image.width, image.height);
    const c = document.createElement("canvas"); c.width = image.width; c.height = image.height;
    const ctx = c.getContext("2d");
    const img = new Image(); img.src = data; await img.decode();
    ctx.drawImage(img, 0, 0);
    const px = ctx.getImageData(0, 0, c.width, c.height);
    for (let i = 0; i < mask.data.length; i++) px.data[i * 4 + 3] = mask.data[i];
    ctx.putImageData(px, 0, 0);
    post({ t: "done", id, data: c.toDataURL("image/png") });
  } catch (e) { post({ t: "error", id, message: String(e && e.message || e) }); }
}
const onMsg = (ev) => { try { const m = JSON.parse(typeof ev.data === "string" ? ev.data : ""); if (m.t === "cut") cut(m.id, m.data); } catch (e) {} };
window.addEventListener("message", onMsg); document.addEventListener("message", onMsg);
window.__cut = cut;
post({ t: "ready" });
</script></body></html>`;
}
