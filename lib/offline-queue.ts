import AsyncStorage from "@react-native-async-storage/async-storage";
import { AppState } from "react-native";
import { supabase } from "@/lib/supabase";

/** طابور إجراءات بسيطة بيتحفظ لو النت قطع وبيتبعت لما يرجع (إشعارات: مقروء/تثبيت/إخفاء). */
type Job = { table: "notifications"; patch: Record<string, unknown>; ids: string[]; at: number };
const KEY = "wanas.offlineQueue.v1";
let flushing = false;

export function isNetworkError(err: unknown): boolean {
  const m = String((err as { message?: string } | null)?.message ?? err ?? "").toLowerCase();
  return /network|fetch|timeout|offline|failed to|connection/.test(m);
}

async function read(): Promise<Job[]> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Job[]) : [];
  } catch {
    return [];
  }
}

export async function enqueueUpdate(job: Omit<Job, "at">): Promise<void> {
  const list = await read();
  list.push({ ...job, at: Date.now() });
  try { await AsyncStorage.setItem(KEY, JSON.stringify(list.slice(-100))); } catch { /* مش حرج */ }
}

/** يبعت اللي في الطابور؛ اللي يفشل بسبب النت يفضل، واللي يفشل لسبب تاني يتشال. يرجّع عدد اللي اتبعت. */
export async function flushQueue(): Promise<number> {
  if (flushing) return 0;
  flushing = true;
  let sent = 0;
  try {
    const list = await read();
    const keep: Job[] = [];
    for (const job of list) {
      const { error } = await supabase.from(job.table).update(job.patch).in("id", job.ids);
      if (!error) sent += 1;
      else if (isNetworkError(error)) keep.push(job);
    }
    try { await AsyncStorage.setItem(KEY, JSON.stringify(keep)); } catch { /* مش حرج */ }
  } finally {
    flushing = false;
  }
  return sent;
}

/** يشغّل الإرسال أول ما التطبيق يرجع للمقدمة. */
export function startQueueFlusher(): () => void {
  void flushQueue();
  const sub = AppState.addEventListener("change", (s) => { if (s === "active") void flushQueue(); });
  return () => sub.remove();
}
