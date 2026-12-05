import { useEffect, useRef } from "react";
import { supabase } from "@/lib/supabase";

/**
 * تحديث تلقائي لحظي: أي إضافة/تعديل في الجدول بينادي onChange.
 * مش بديل عن useResync — ده للتغيير اللحظي، وuseResync بيفضل شبكة أمان لو الاتصال وقع.
 */
export function useLiveTable(table: string, onChange: () => void, filter?: string): void {
  const cb = useRef(onChange);
  cb.current = onChange;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const spec = { event: "*" as const, schema: "public", table, ...(filter ? { filter } : {}) };
    const ch = supabase
      .channel(`live-${table}-${Math.random().toString(36).slice(2, 8)}`)
      .on("postgres_changes", spec, () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => { try { cb.current(); } catch { /* الشاشة اتقفلت */ } }, 400);
      })
      .subscribe();
    return () => {
      if (timer) clearTimeout(timer);
      void supabase.removeChannel(ch);
    };
  }, [table, filter]);
}
