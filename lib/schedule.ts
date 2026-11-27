import { supabase } from "@/lib/supabase";

export type ScheduledItem = { id: string; kind: "post" | "story"; payload: Record<string, unknown>; publish_at: string; tz: string; status: "pending" | "published" | "failed" | "canceled"; error: string | null };

/** Schedule a post/story. publishAt is a UTC Date (use zonedToUtc from lib/timezones). payload: post {body, media_url, media_type, audience, category, music, allow_comments, mentions}; story {media_url, caption, allow_comments} (stories are video). Media must already be uploaded. */
export async function scheduleItem(kind: "post" | "story", payload: Record<string, unknown>, publishAt: Date, tz: string) {
  return supabase.rpc("schedule_item", { p_kind: kind, p_payload: payload, p_publish_at: publishAt.toISOString(), p_tz: tz });
}
export const cancelScheduled = (id: string) => supabase.rpc("cancel_scheduled", { p_id: id });
export async function listScheduled(): Promise<ScheduledItem[]> {
  const { data } = await supabase.from("scheduled_items").select("id, kind, payload, publish_at, tz, status, error").order("publish_at", { ascending: true }).limit(100);
  return (data as ScheduledItem[]) ?? [];
}
