import { supabase } from "@/lib/supabase";

export type Cue = { s: number; e: number; t: string };
const mem = new Map<string, Cue[]>();

/** بيجيب ترجمة الكليب (بتتولّد مرة واحدة على السيرفر وبتتخزّن). null = فشل مؤقت، [] = مفيش كلام. */
export async function fetchCaptions(postId: string): Promise<Cue[] | null> {
  const hit = mem.get(postId);
  if (hit) return hit;
  try {
    const { data, error } = await supabase.functions.invoke("captions", { body: { post: postId } });
    if (error || !data?.ok) return null;
    const cues = (Array.isArray(data.cues) ? data.cues : []) as Cue[];
    mem.set(postId, cues);
    return cues;
  } catch {
    return null;
  }
}

export function cueAt(cues: Cue[], t: number): string {
  for (const c of cues) if (t >= c.s && t <= c.e) return c.t;
  return "";
}
