/** ينادي سلسلة دوال بالترتيب: أول رد فيه نص مفيد يكسب، وأي فشل بيروح للي بعده بهدوء. */
import { supabase } from "@/lib/supabase";

export async function invokeChain(names: string[], body: Record<string, unknown>): Promise<{ text: string; fn: string } | null> {
  for (const fn of names) {
    try {
      const { data, error } = await supabase.functions.invoke(fn, { body });
      if (error) continue;
      const d = data as { text?: string; silent?: boolean } | null;
      const text = String(d?.text ?? "").trim();
      if (text) return { text, fn };
      if (d?.silent) return { text: "", fn }; // صمت حقيقي: مفيش داعي نكمّل
    } catch { /* الدالة اللي بعدها */ }
  }
  return null;
}
