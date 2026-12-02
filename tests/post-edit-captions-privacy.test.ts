import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({ supabase: { functions: { invoke: async () => ({ data: null, error: null }) } } }));

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("clip captions: cueAt", async () => {
  const { cueAt } = await import("@/lib/clip-captions");
  const cues = [{ s: 0, e: 2, t: "أهلا" }, { s: 2.5, e: 4, t: "ازيك" }];
  it("finds the active cue, inclusive of edges", () => {
    expect(cueAt(cues, 1)).toBe("أهلا");
    expect(cueAt(cues, 0)).toBe("أهلا");
    expect(cueAt(cues, 4)).toBe("ازيك");
  });
  it("returns empty string in gaps, before and after", () => {
    expect(cueAt(cues, 2.2)).toBe("");
    expect(cueAt(cues, 10)).toBe("");
    expect(cueAt([], 1)).toBe("");
  });
});

describe("clip captions: fetchCaptions", () => {
  it("null on failure, [] kept for silent clips and cached", async () => {
    vi.resetModules();
    let calls = 0;
    vi.doMock("@/lib/supabase", () => ({ supabase: { functions: { invoke: async () => { calls++; return calls === 1 ? { data: { ok: false }, error: null } : { data: { ok: true, cues: [] }, error: null }; } } } }));
    const { fetchCaptions } = await import("@/lib/clip-captions");
    expect(await fetchCaptions("p1")).toBeNull();
    expect(await fetchCaptions("p1")).toEqual([]);
    expect(await fetchCaptions("p1")).toEqual([]);
    expect(calls).toBe(2);
  });
  it("null when the call throws", async () => {
    vi.resetModules();
    vi.doMock("@/lib/supabase", () => ({ supabase: { functions: { invoke: async () => { throw new Error("net"); } } } }));
    const { fetchCaptions } = await import("@/lib/clip-captions");
    expect(await fetchCaptions("p2")).toBeNull();
  });
});

describe("tag privacy migration (static review; live behavior needs DB test)", () => {
  const sql = read("supabase/migrations/20261202200000_tag_privacy.sql");
  it("limits tag_policy to everyone/following/nobody, default everyone", () => {
    expect(sql).toMatch(/tag_policy text not null default 'everyone'/);
    expect(sql).toMatch(/check \(tag_policy in \('everyone','following','nobody'\)\)/);
  });
  it("can_tag: self always allowed, nobody denies, following checks target follows tagger", () => {
    expect(sql).toMatch(/p_tagger = p_target then true/);
    expect(sql).toMatch(/when 'nobody' then false/);
    expect(sql).toMatch(/f\.follower_id = p_target and f\.followed_id = p_tagger/);
  });
  it("server trigger strips new disallowed tags but keeps existing ones", () => {
    expect(sql).toMatch(/before insert or update of media on public\.posts/);
    expect(sql).toMatch(/\(t->>'id'\) = any\(old_ids\)/);
    expect(sql).toMatch(/can_tag\(new\.author_id/);
  });
  it("remove_my_tag requires auth and removes only the caller", () => {
    expect(sql).toMatch(/if me is null then raise exception/);
    expect(sql).toMatch(/x->>'id' <> me/);
    expect(sql).toMatch(/grant execute on function public\.remove_my_tag\(uuid\) to authenticated/);
  });
  it("SECURITY DEFINER functions pin search_path", () => {
    const defs = sql.match(/security definer/g)?.length ?? 0;
    const pinned = sql.match(/security definer set search_path = public/g)?.length ?? 0;
    expect(defs).toBeGreaterThan(0);
    expect(pinned).toBe(defs);
  });
});

describe("edit-post screen (static guards)", () => {
  const src = read("app/edit-post.tsx");
  it("keeps legacy media_url/media_type mirrored to first item", () => {
    expect(src).toMatch(/media_url: out\[0\]\?\.url \?\? null/);
    expect(src).toMatch(/media_type: out\[0\]\?\.type \?\? null/);
  });
  it("notifies only newly tagged people, never self", () => {
    expect(src).toMatch(/filter\(\(x\) => x !== meId && !before\.has\(x\)\)/);
  });
  it("caps items at MAX_POST_MEDIA", () => {
    expect(src).toMatch(/slice\(0, MAX_POST_MEDIA\)/);
  });
});
