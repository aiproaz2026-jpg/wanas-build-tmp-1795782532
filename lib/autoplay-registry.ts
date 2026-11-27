/**
 * مسجّل التشغيل التلقائي: كل مرفق فيديو بيبلّغ عن نسبة ظهوره على الشاشة، والأكثر ظهورًا (٦٠٪ على الأقل)
 * هو الوحيد اللي ليه مشغّل (مشغّل واحد في كل وقت = مفيش OOM في قوائم فيها عشرات الفيديوهات).
 */
type Entry = { visible: number; at: number };
const entries = new Map<string, Entry>();
const subs = new Set<(active: string | null) => void>();
let active: string | null = null;
let manual: string | null = null;

function recompute() {
  const now = Date.now();
  let best: string | null = null;
  let bestV = 0.6;
  entries.forEach((e, id) => {
    if (now - e.at > 3000) { entries.delete(id); return; }
    if (e.visible >= bestV) { bestV = e.visible; best = id; }
  });
  if (manual) best = manual;
  if (best !== active) {
    active = best;
    subs.forEach((s) => s(active));
  }
}

export function reportVisibility(id: string, visible: number) {
  entries.set(id, { visible, at: Date.now() });
  recompute();
}
export function dropVideo(id: string) {
  entries.delete(id);
  if (manual === id) manual = null;
  recompute();
}
/** المستخدم ضغط تشغيل بنفسه: ده المشغّل الوحيد لحد ما يتغيّر. */
export function claimManual(id: string | null) {
  manual = id;
  recompute();
}
export function subscribeActive(cb: (a: string | null) => void): () => void {
  subs.add(cb);
  cb(active);
  return () => { subs.delete(cb); };
}
export function activeVideoCount(): number {
  return active ? 1 : 0;
}

/** لما فيديو يخلص: القائمة (لو سجّلت مستمع) تنزل للتالي. */
let endedHandler: (() => void) | null = null;
export function setEndedHandler(fn: (() => void) | null) { endedHandler = fn; }
export function videoEnded(id: string) {
  if (manual === id) manual = null;
  entries.delete(id);
  recompute();
  endedHandler?.();
}
