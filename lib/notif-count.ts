import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "@/lib/supabase";

/** إشعارات الرسايل والمكالمات مكانها قسم الرسايل، مش الإشعارات العامة. */
export const MESSAGE_KINDS = ["call", "message"];

const localKey = (uid: string) => `wanas.notif.local.${uid}`;

async function hiddenIds(uid: string): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(localKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { hidden?: string[] };
    return Array.isArray(parsed.hidden) ? parsed.hidden : [];
  } catch {
    return [];
  }
}

/**
 * رقم واحد للإشعارات غير المقروءة، محسوب بنفس شروط شاشة الإشعارات:
 * من غير الرسايل والمكالمات، ومن غير أي إشعار مخفي.
 * الجرس والتبويب والفلتر لازم ياخدوا الرقم من هنا بس.
 */
export async function countUnreadNotifications(uid: string): Promise<number> {
  try {
    const hidden = await hiddenIds(uid);
    let rows: { id: string; kind: string | null; hidden_at?: string | null }[] = [];
    const full = await supabase
      .from("notifications")
      .select("id, kind, hidden_at")
      .eq("recipient_id", uid)
      .is("read_at", null)
      .limit(500);
    if (full.error) {
      const basic = await supabase.from("notifications").select("id, kind").eq("recipient_id", uid).is("read_at", null).limit(500);
      if (basic.error) return 0;
      rows = (basic.data ?? []) as { id: string; kind: string | null }[];
    } else {
      rows = (full.data ?? []) as { id: string; kind: string | null; hidden_at?: string | null }[];
    }
    const hideSet = new Set(hidden);
    return rows.filter((r) => !MESSAGE_KINDS.includes(r.kind ?? "") && !r.hidden_at && !hideSet.has(r.id)).length;
  } catch {
    return 0;
  }
}
