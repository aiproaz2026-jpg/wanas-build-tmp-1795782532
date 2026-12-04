/** منطق مهام المساعد (ai_jobs): إدخال مهمة، استدعاء العامل، ومراقبة الحالة بالاستطلاع كل 3 ثواني. */
export type JobKind = "chat" | "image" | "video";
export type JobStatus = "queued" | "running" | "done" | "failed";
export type JobRow = { id: string; chat_id: string; kind: JobKind; status: JobStatus; error: string | null; created_at: string };
export type CtxMsg = { role: "user" | "assistant"; content: string };

/** أقل واجهة من supabase-js بنحتاجها (عشان الاختبار بـ mock). */
type Res<T> = PromiseLike<{ data: T | null; error: unknown }>;
export type JobsClient = {
  from: (t: string) => {
    insert: (v: Record<string, unknown>) => { select: (c: string) => { single: () => Res<{ id: string }> } };
    select: (c: string) => { eq: (k: string, v: string) => { order: (k: string, o: { ascending: boolean }) => { limit: (n: number) => Res<JobRow[]> } } };
  };
  functions: { invoke: (name: string, o: { body: Record<string, unknown> }) => PromiseLike<unknown> };
};

export const POLL_MS = 3000;
export const CHAT_HANDOFF_MS = 20000;
/** مهمة شغّالة أكتر من كده نعتبرها واقفة ومنفضلش نستناها. */
export const STALE_MS = 15 * 60 * 1000;

export const lastContext = (msgs: CtxMsg[]): CtxMsg[] => msgs.slice(-12).map((m) => ({ role: m.role, content: m.content }));
export const isActive = (j: Pick<JobRow, "status" | "created_at">, now = Date.now()) =>
  (j.status === "queued" || j.status === "running") && now - new Date(j.created_at).getTime() < STALE_MS;

/** بيدخّل مهمة وبينده العامل فورًا (من غير ما يستنى رده). بيرجّع id المهمة. */
export async function submitJob(c: JobsClient, a: { chatId: string; kind: JobKind; prompt: string; context: CtxMsg[] }): Promise<string> {
  const ins = await c.from("ai_jobs").insert({ chat_id: a.chatId, kind: a.kind, prompt: a.prompt, context: lastContext(a.context), status: "queued" }).select("id").single();
  if (ins.error || !ins.data) throw ins.error ?? new Error("job insert failed");
  kick(c, ins.data.id);
  return ins.data.id;
}
export function kick(c: JobsClient, jobId: string) {
  // الـcron بيلحقها كل دقيقة لو النداء ده فشل
  try { void Promise.resolve(c.functions.invoke("ai-job-worker", { body: { job_id: jobId } })).catch(() => undefined); } catch { /* ignore */ }
}

export type JobsState = { active: JobRow[]; finished: JobRow[] };
/** حالة مهام المحادثة: الشغّالة، والمنتهية (done/failed) من اللي بنتابعها. */
export async function checkJobs(c: JobsClient, chatId: string, tracked: ReadonlySet<string>, now = Date.now()): Promise<JobsState> {
  const r = await c.from("ai_jobs").select("id, chat_id, kind, status, error, created_at").eq("chat_id", chatId).order("created_at", { ascending: false }).limit(10);
  const rows = r.data ?? [];
  return { active: rows.filter((j) => isActive(j, now)), finished: rows.filter((j) => tracked.has(j.id) && (j.status === "done" || j.status === "failed")) };
}

/** بيستطلع كل POLL_MS لحد ما مفيش مهمة شغّالة. بيستدعي onFinished مرة لكل مهمة منتهية. */
export async function watchJobs(c: JobsClient, chatId: string, o: {
  tracked: Set<string>; onFinished: (j: JobRow) => void | Promise<void>; isCancelled: () => boolean;
  sleep?: (ms: number) => Promise<void>; now?: () => number; maxMs?: number;
}): Promise<"idle" | "cancelled" | "timeout"> {
  const sleep = o.sleep ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = o.now ?? Date.now;
  const t0 = now(); const seen = new Set<string>();
  for (;;) {
    if (o.isCancelled()) return "cancelled";
    let st: JobsState | null = null;
    try { st = await checkJobs(c, chatId, o.tracked, now()); } catch { st = null; /* شبكة واقعة: نعيد */ }
    if (o.isCancelled()) return "cancelled";
    if (st) {
      for (const j of st.finished) if (!seen.has(j.id)) { seen.add(j.id); o.tracked.delete(j.id); await o.onFinished(j); }
      if (!st.active.length) return "idle";
      for (const j of st.active) o.tracked.add(j.id);
    }
    if (now() - t0 > (o.maxMs ?? STALE_MS)) return "timeout";
    await sleep(POLL_MS);
  }
}

/** رسائل قديمة اتحفظت كنص بس ("(صورة) (صورة)" / "(video) (فيديو)") من غير الميديا نفسها: بنخبّيها. */
export const isPlaceholder = (m: { role: string; content: string; img?: string; video?: string }) =>
  m.role === "assistant" && !m.img && !m.video && /^(\s*[\[(]\s*(صورة|صوره|فيديو|فديو|video|image|photo|picture)\s*[\])]\s*)+$/i.test(m.content);

/** الكلمات متخزنة كـ \\uXXXX وبتتفك وقت التشغيل (عشان مستخرج الترجمة ما يعتبرهاش نصوص شاشة). */
const dec = (x: string) => x.replace(/\\u([0-9a-f]{4})/gi, (_m, h: string) => String.fromCharCode(parseInt(h, 16)));
const NOUN_IMG = dec("(?:\\u0635\\u0648\\u0631\\u0629|\\u0635\\u0648\\u0631\\u0647|\\u0635\\u0648\\u0631|\\u0631\\u0633\\u0645\\u0629|\\u0631\\u0633\\u0645\\u0647|\\u0644\\u0648\\u062d\\u0629|\\u0644\\u0648\\u062d\\u0647|\\u0644\\u0648\\u062c\\u0648|\\u0634\\u0639\\u0627\\u0631|\\u0628\\u0648\\u0633\\u062a\\u0631|\\u062a\\u0635\\u0645\\u064a\\u0645|\\u0627\\u064a\\u0645\\u0648\\u062c\\u064a|image|picture|pic|photo|logo|poster|illustration|portrait|wallpaper)");
const NOUN_VID = dec("(?:\\u0641\\u064a\\u062f\\u064a\\u0648|\\u0641\\u062f\\u064a\\u0648|\\u06a4\\u064a\\u062f\\u064a\\u0648|\\u0645\\u0642\\u0637\\u0639|\\u0631\\u064a\\u0644\\u0632|\\u0631\\u064a\\u0644|\\u0643\\u0644\\u064a\\u0628|\\u0627\\u0646\\u064a\\u0645\\u064a\\u0634\\u0646|clip|video|reel|animation)");
const VERB = dec("(?:\\u0639\\u0627\\u0648\\u0632|\\u0639\\u0627\\u064a\\u0632|\\u0639\\u0627\\u0648\\u0632\\u0629|\\u0639\\u0627\\u064a\\u0632\\u0629|\\u0639\\u0627\\u0648\\u0632\\u0647|\\u0639\\u0627\\u064a\\u0632\\u0647|\\u0627\\u0639\\u0645\\u0644|\\u0627\\u0639\\u0645\\u0644\\u064a|\\u0627\\u0639\\u0645\\u0644\\u0651\\u064a|\\u0627\\u0639\\u0645\\u0644\\u0649|\\u0627\\u0637\\u0644\\u0639|\\u0627\\u0637\\u0644\\u0639\\u0644\\u064a|\\u0637\\u0644\\u0639\\u0644\\u064a|\\u0637\\u0644\\u0651\\u0639\\u0644\\u064a|\\u0647\\u0627\\u062a|\\u0647\\u0627\\u062a\\u0644\\u064a|\\u062c\\u064a\\u0628|\\u062c\\u064a\\u0628\\u0644\\u064a|\\u0627\\u0631\\u0633\\u0645|\\u0627\\u0631\\u0633\\u0645\\u0644\\u064a|\\u0648\\u0644\\u0651\\u062f|\\u0648\\u0644\\u062f|\\u0635\\u0645\\u0645|\\u0635\\u0645\\u0645\\u0644\\u064a|\\u0633\\u0648\\u064a|\\u0633\\u0648\\u0651\\u064a|\\u0627\\u0628\\u0639\\u062a\\u0644\\u064a|\\u0627\\u0628\\u0639\\u062a|\\u0648\\u0631\\u064a\\u0646\\u064a|\\u0648\\u0631\\u0651\\u064a\\u0646\\u064a|\\u0645\\u062d\\u062a\\u0627\\u062c|\\u0646\\u0641\\u0633\\u064a|\\u0645\\u0645\\u0643\\u0646|\\u0644\\u0648 \\u0633\\u0645\\u062d\\u062a|\\u0645\\u0646 \\u0641\\u0636\\u0644\\u0643|\\u062a\\u0642\\u062f\\u0631|\\u0627\\u0631\\u064a\\u062f|\\u0623\\u0631\\u064a\\u062f|\\u0627\\u0628\\u063a\\u0649|\\u0627\\u0628\\u064a|generate|draw|create|make|i want|i need|give me|show me|can you|could you|please)");
const IMG_RE = new RegExp(`${VERB}[^\\n]{0,60}${NOUN_IMG}|^\\s*${NOUN_IMG}\\s`, "i");
const VID_RE = new RegExp(`${VERB}[^\\n]{0,60}${NOUN_VID}|^\\s*${NOUN_VID}\\s`, "i");

const EXTRA_VERB = dec("(?:\\u062a\\u062e\\u064a\\u0644|\\u0627\\u0646\\u0634\\u0626|\\u0623\\u0646\\u0634\\u0626|\\u0627\\u0646\\u0634\\u0649\\u0621|\\u0627\\u0631\\u0633\\u0645|\\u0627\\u0631\\u0633\\u0645\\u0644\\u064a|\\u0627\\u0631\\u0633\\u0645\\u0644\\u0649|\\u0627\\u0639\\u0645\\u0644\\u0644\\u064a|\\u0627\\u0639\\u0645\\u0644\\u064a|\\u0648\\u0644\\u0651\\u062f\\u0644\\u064a|\\u0648\\u0644\\u062f\\u0644\\u064a|\\u0635\\u0645\\u0645\\u0644\\u064a|\\u0646\\u0641\\u0630|\\u0646\\u0641\\u0651\\u0630|\\u0639\\u0627\\u0645\\u0644|imagine|render|produce)");
const IMG_RE2 = new RegExp(`${EXTRA_VERB}[^\\n]{0,60}${NOUN_IMG}`, "i");
const VID_RE2 = new RegExp(`${EXTRA_VERB}[^\\n]{0,60}${NOUN_VID}`, "i");
const DRAW_RE = new RegExp(dec("^\\s*(?:\\u0627\\u0631\\u0633\\u0645(?:\\u0644\\u064a|\\u0644\\u0649)?|\\u0627\\u0631\\u064a\\u062f\\s+\\u0631\\u0633\\u0645|\\u0639\\u0627\\u064a\\u0632\\s+\\u0631\\u0633\\u0645|\\u0639\\u0627\\u0648\\u0632\\s+\\u0631\\u0633\\u0645)(?:\\s|$)"), "i");
const NOUN_ANY = new RegExp(`${NOUN_IMG}|${NOUN_VID}`, "i");
/** شكوى «فين الصورة؟»: مش طلب جديد، فنعيد آخر طلب ميديا اتبعت. */
const COMPLAINT_RE = /(فين|وين|مش\s*(?:ظاهر|شايف|بتظهر|طالع)|لسه|مظهرتش|ما\s*ظهرت|اتاخر|وصلت\s*لفين|where)/i;
const normalize = (s: string) => s.replace(/[\u064B-\u065F\u0640]/g, "").replace(/[أإآ]/g, "ا");

export type MediaIntent = "image" | "video" | null;
/** بيحدد من نص المستخدم لوحده (من غير ما نستنى رد الموديل) لو طلب صورة أو فيديو بأي صياغة. */
export function detectMedia(raw: string): MediaIntent {
  const t = normalize(raw);
  if (COMPLAINT_RE.test(t) && NOUN_ANY.test(t) && t.length < 40 && !new RegExp(VERB, "i").test(t)) return null;
  if (VID_RE.test(t) || VID_RE2.test(t)) return "video";
  if (IMG_RE.test(t) || IMG_RE2.test(t) || DRAW_RE.test(t)) return "image";
  return null;
}
/** شكوى على صورة/فيديو ما ظهرش (بنعيد آخر طلب). */
export function isMediaComplaint(raw: string): boolean {
  const t = normalize(raw);
  return t.length < 40 && COMPLAINT_RE.test(t) && NOUN_ANY.test(t) && !new RegExp(VERB, "i").test(t);
}
/** بيشيل علامات الماركداون (**، __، #) من نص المساعد في الفقاعة. */
export const stripMd = (s: string): string =>
  s.replace(/\*\*([^*]+)\*\*/g, "$1").replace(/\*\*/g, "").replace(/__([^_]+)__/g, "$1").replace(/^\s{0,3}#{1,6}\s+/gm, "").replace(/^\s*\*\s+/gm, "• ").replace(/`+/g, "");

/** رد المساعد النصي بيدّعي إنه بينفّذ صورة/فيديو (من غير ما يكون فيه توليد فعلي). */
export function claimsGeneration(reply: string): boolean {
  const t = normalize(reply);
  return /(جاري|جاري\s*ال|بنفذ|هنفذ|ثواني\s*(?:وتكون|و)|لحظات\s*وتكون|بعمل\s*ال(?:صور|فيديو))/.test(t) && /(صور|رسم|فيديو|مقطع|image|video)/i.test(t);
}
/** آخر رسالة مستخدم فيها اسم صورة/فيديو (للشكوى «فين الصورة؟» لما الطلب الأصلي ما اتعرفش). */
export function guessMediaFromText(raw: string): MediaIntent {
  const t = normalize(raw);
  if (new RegExp(NOUN_VID, "i").test(t)) return "video";
  if (new RegExp(NOUN_IMG, "i").test(t)) return "image";
  return null;
}
