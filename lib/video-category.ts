/** Video categories (posts.category, only meaningful when media_type = 'video'). NULL = old/uncategorized. */
export const VIDEO_CATEGORIES = [
  { key: "religious", label: "ديني" },
  { key: "funny", label: "مضحك" },
  { key: "cooking", label: "طبخ" },
  { key: "culture", label: "ثقافة" },
  { key: "sports", label: "رياضة" },
  { key: "arts", label: "فنون" },
  { key: "drawing", label: "رسم" },
  { key: "other", label: "أخرى" },
] as const;
export type VideoCategory = (typeof VIDEO_CATEGORIES)[number]["key"];
/** Chip "الكل" = no filter. Apply to the feed query: q = applyVideoCategory(q, cat). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function applyVideoCategory<T extends { eq: (c: string, v: string) => T }>(q: T, cat: VideoCategory | "all" | null | undefined): T {
  return cat && cat !== "all" ? q.eq("category", cat) : q;
}
