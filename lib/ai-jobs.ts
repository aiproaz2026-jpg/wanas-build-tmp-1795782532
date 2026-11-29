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
