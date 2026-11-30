import { describe, expect, it, vi } from "vitest";
import { checkJobs, isActive, lastContext, submitJob, watchJobs, type JobRow, type JobsClient } from "../lib/ai-jobs";

const row = (id: string, status: JobRow["status"], ageMs = 1000, now = 1_000_000_000_000): JobRow =>
  ({ id, chat_id: "c1", kind: "image", status, error: null, created_at: new Date(now - ageMs).toISOString() });

function mock(seq: JobRow[][]) {
  let i = 0; const inserted: Record<string, unknown>[] = []; const invoked: unknown[] = [];
  const c: JobsClient = {
    from: () => ({
      insert: (v) => { inserted.push(v); return { select: () => ({ single: async () => ({ data: { id: "j1" }, error: null }) }) }; },
      select: () => ({ eq: () => ({ order: () => ({ limit: async () => ({ data: seq[Math.min(i++, seq.length - 1)], error: null }) }) }) }),
    }),
    functions: { invoke: async (n, o) => { invoked.push([n, o.body]); return {}; } },
  };
  return { c, inserted, invoked };
}

describe("ai jobs", () => {
  it("context keeps the last 12 messages", () => {
    const m = Array.from({ length: 20 }, (_, i) => ({ role: "user" as const, content: String(i) }));
    expect(lastContext(m)).toHaveLength(12);
    expect(lastContext(m)[0].content).toBe("8");
  });
  it("stale running jobs are not active", () => {
    const now = 1_000_000_000_000;
    expect(isActive(row("a", "running", 1000, now), now)).toBe(true);
    expect(isActive(row("a", "running", 16 * 60_000, now), now)).toBe(false);
    expect(isActive(row("a", "done"), now)).toBe(false);
  });
  it("submit inserts a queued job and kicks the worker", async () => {
    const { c, inserted, invoked } = mock([[]]);
    expect(await submitJob(c, { chatId: "c1", kind: "video", prompt: "p", context: [{ role: "user", content: "x" }] })).toBe("j1");
    expect(inserted[0]).toMatchObject({ chat_id: "c1", kind: "video", status: "queued" });
    expect(invoked[0]).toEqual(["ai-job-worker", { job_id: "j1" }]);
  });
  it("checkJobs returns tracked finished jobs only", async () => {
    const { c } = mock([[row("a", "done"), row("b", "done"), row("c", "running")]]);
    const r = await checkJobs(c, "c1", new Set(["a"]), 1_000_000_000_000);
    expect(r.finished.map((j) => j.id)).toEqual(["a"]);
    expect(r.active.map((j) => j.id)).toEqual(["c"]);
  });
  it("watch polls every 3s until done then reports once", async () => {
    const t0 = Date.now();
    const mk = (s: JobRow["status"]): JobRow => ({ ...row("j1", s), created_at: new Date(t0).toISOString() });
    const { c } = mock([[mk("queued")], [mk("running")], [mk("done")], [mk("done")]]);
    const sleeps: number[] = []; const fin: string[] = [];
    const r = await watchJobs(c, "c1", { tracked: new Set(["j1"]), isCancelled: () => false, sleep: async (ms) => { sleeps.push(ms); }, onFinished: (j) => { fin.push(j.status); } });
    expect(r).toBe("idle"); expect(sleeps).toEqual([3000, 3000]); expect(fin).toEqual(["done"]);
  });
  it("watch reports failure and survives a network error", async () => {
    const t0 = Date.now(); const failed = { ...row("j1", "failed"), created_at: new Date(t0).toISOString(), error: "boom" };
    let n = 0;
    const c = mock([[failed]]).c;
    const orig = c.from; c.from = (t) => (n++ === 0 ? (() => { throw new Error("net"); })() : orig(t));
    const fin = vi.fn();
    const r = await watchJobs(c, "c1", { tracked: new Set(["j1"]), isCancelled: () => false, sleep: async () => {}, onFinished: fin });
    expect(r).toBe("idle"); expect(fin).toHaveBeenCalledTimes(1); expect(fin.mock.calls[0][0].error).toBe("boom");
  });
  it("watch stops when cancelled", async () => {
    const { c } = mock([[row("j1", "running", 10, Date.now())]]);
    let k = 0;
    expect(await watchJobs(c, "c1", { tracked: new Set(), isCancelled: () => k++ > 2, sleep: async () => {}, onFinished: () => {} })).toBe("cancelled");
  });
});

import { isPlaceholder } from "@/lib/ai-jobs";
describe("isPlaceholder", () => {
  it("hides legacy placeholder-only assistant messages", () => {
    for (const c of ["(صورة) (صورة)", "(video) (فيديو)", "(صورة)", " (فيديو) ", "[صورة]"]) expect(isPlaceholder({ role: "assistant", content: c })).toBe(true);
  });
  it("keeps real messages and media", () => {
    expect(isPlaceholder({ role: "assistant", content: "تمام، دي الصورة", img: "https://x/y.jpg" })).toBe(false);
    expect(isPlaceholder({ role: "assistant", content: "(صورة)", img: "https://x/y.jpg" })).toBe(false);
    expect(isPlaceholder({ role: "assistant", content: "ازيك يا باشا" })).toBe(false);
    expect(isPlaceholder({ role: "user", content: "(صورة)" })).toBe(false);
  });
});

import { detectMedia, isMediaComplaint, stripMd } from "@/lib/ai-jobs";
describe("detectMedia", () => {
  it("يلقط صياغات طبيعية", () => {
    expect(detectMedia("عاوز صورة لوحده ست بتقرأ قرآن في بيتها بزي اسلامي محتشم")).toBe("image");
    expect(detectMedia("عايزة صوره لقطة")).toBe("image");
    expect(detectMedia("ممكن تطلعلي صورة غروب")).toBe("image");
    expect(detectMedia("صورة قطة")).toBe("image");
    expect(detectMedia("اعملي فيديو لرجل في الصحرا")).toBe("video");
    expect(detectMedia("عاوز فيديو عن البحر")).toBe("video");
    expect(detectMedia("i want a picture of a cat")).toBe("image");
  });
  it("مش بيلقط كلام عادي ولا شكوى", () => {
    expect(detectMedia("اهلا")).toBeNull();
    expect(detectMedia("فين الصورة")).toBeNull();
    expect(detectMedia("وصلت لفين")).toBeNull();
    expect(isMediaComplaint("فين الصورة")).toBe(true);
    expect(isMediaComplaint("عاوز صورة")).toBe(false);
  });
  it("بيشيل النجوم", () => { expect(stripMd('**صورة** "x" **')).toBe('صورة "x" '); });
});
