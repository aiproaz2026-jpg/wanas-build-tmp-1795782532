import { describe, expect, it } from "vitest";
import { MAX_POST_MEDIA, isCarousel, parsePostMedia, postMediaItems } from "@/lib/post-media-items";

describe("album posts: parsePostMedia", () => {
  it("returns [] for empty, null, bad JSON", () => {
    expect(parsePostMedia(null)).toEqual([]);
    expect(parsePostMedia("")).toEqual([]);
    expect(parsePostMedia("{not json")).toEqual([]);
    expect(parsePostMedia(42)).toEqual([]);
  });
  it("accepts an array or a JSON string and keeps order", () => {
    const arr = [{ url: "a.jpg", type: "image" }, { url: "b.mp4", type: "video/mp4", dur: 12.4 }];
    const a = parsePostMedia(arr);
    expect(a.map((x) => x.url)).toEqual(["a.jpg", "b.mp4"]);
    expect(a[1]).toMatchObject({ type: "video", dur: 12 });
    expect(parsePostMedia(JSON.stringify(arr))).toEqual(a);
  });
  it("wraps a single object", () => {
    expect(parsePostMedia({ url: "x.png", type: "photo" })).toEqual([{ url: "x.png", type: "image" }]);
  });
  it("drops items with no url, unknown type, or non-objects", () => {
    const r = parsePostMedia([{ url: " ", type: "image" }, { url: "a", type: "audio" }, null, "x", { url: " ok.jpg ", type: "IMAGE" }]);
    expect(r).toEqual([{ url: "ok.jpg", type: "image" }]);
  });
  it("keeps only positive numeric dimensions", () => {
    const [it] = parsePostMedia([{ url: "a", type: "image", w: 100.6, h: 0, dur: -3 }]);
    expect(it).toEqual({ url: "a", type: "image", w: 101 });
  });
  it(`caps at ${MAX_POST_MEDIA} items`, () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ url: `u${i}`, type: "image" }));
    const r = parsePostMedia(many);
    expect(r).toHaveLength(MAX_POST_MEDIA);
    expect(r[MAX_POST_MEDIA - 1].url).toBe(`u${MAX_POST_MEDIA - 1}`);
  });
});

describe("per-item tags", () => {
  it("keeps tags on the item they belong to", () => {
    const r = parsePostMedia([
      { url: "a", type: "image", tags: [{ id: "1", username: "sara", name: "Sara" }] },
      { url: "b", type: "image", tags: [{ id: "2", username: "omar" }] },
      { url: "c", type: "image" },
    ]);
    expect(r[0].tags).toEqual([{ id: "1", username: "sara", name: "Sara", avatar: null }]);
    expect(r[1].tags?.[0].id).toBe("2");
    expect(r[2].tags).toBeUndefined();
  });
  it("drops malformed tags and omits empty tag arrays", () => {
    const r = parsePostMedia([{ url: "a", type: "image", tags: [{ id: 1, username: "x" }, { id: "2" }, null] }]);
    expect(r[0].tags).toBeUndefined();
  });
  it("caps tags per item at 20", () => {
    const tags = Array.from({ length: 25 }, (_, i) => ({ id: `${i}`, username: `u${i}` }));
    expect(parsePostMedia([{ url: "a", type: "image", tags }])[0].tags).toHaveLength(20);
  });
});

describe("postMediaItems / isCarousel (legacy compatibility)", () => {
  it("falls back to media_url + media_type for old posts", () => {
    expect(postMediaItems({ media_url: "old.jpg", media_type: "image" })).toEqual([{ url: "old.jpg", type: "image" }]);
    expect(isCarousel({ media_url: "old.jpg", media_type: "image" })).toBe(false);
  });
  it("prefers posts.media over legacy columns", () => {
    const p = { media_url: "old.jpg", media_type: "image", media: [{ url: "a", type: "image" }, { url: "b", type: "video" }] };
    expect(postMediaItems(p).map((x) => x.url)).toEqual(["a", "b"]);
    expect(isCarousel(p)).toBe(true);
  });
  it("falls back when media is empty array; null post is safe", () => {
    expect(postMediaItems({ media: [], media_url: "z.mp4", media_type: "video/mp4" })).toEqual([{ url: "z.mp4", type: "video" }]);
    expect(postMediaItems(null)).toEqual([]);
    expect(postMediaItems({ media_url: "f.pdf", media_type: "file" })).toEqual([]);
  });
  it("text-only post has no media", () => {
    expect(postMediaItems({ media_url: null, media_type: null, media: null })).toEqual([]);
  });
});
