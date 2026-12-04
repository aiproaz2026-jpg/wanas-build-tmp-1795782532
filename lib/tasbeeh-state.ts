/** منطق عدّاد التسبيح كدوال نقية — عشان الاختبارات تثبت إن العدّاد بيكمّل ومش بيتصفّر لوحده. */
export type TasbeehState = { counts: Record<string, number>; total: number };

export const emptyState = (): TasbeehState => ({ counts: {}, total: 0 });

/** لمسة واحدة: تزيد عدّاد الذكر الحالي والإجمالي — بلا سقف عند الهدف. */
export function tapOnce(state: TasbeehState, key: string): TasbeehState {
  const next = (state.counts[key] ?? 0) + 1;
  return { counts: { ...state.counts, [key]: next }, total: state.total + 1 };
}

/** التصفير بيحصل بالنداء ده (زر التصفير أو الدخول على ذكر تاني): يصفّر عدّاد الذكر ده ويسيب إجمالي اليوم وعدّادات باقي الأذكار. */
export function resetKey(state: TasbeehState, key: string): TasbeehState {
  return { counts: { ...state.counts, [key]: 0 }, total: state.total };
}

/** قراءة الحالة المحفوظة على الجهاز — أي شكل غلط بيرجع حالة فاضية بدل ما يرمي. */
export function parseStored(raw: string | null): TasbeehState {
  if (!raw) return emptyState();
  try {
    const p = JSON.parse(raw) as { counts?: Record<string, number>; total?: number };
    const counts: Record<string, number> = {};
    for (const [k, v] of Object.entries(p.counts ?? {})) if (typeof v === "number" && Number.isFinite(v) && v >= 0) counts[k] = v;
    const total = typeof p.total === "number" && Number.isFinite(p.total) && p.total >= 0 ? p.total : 0;
    return { counts, total };
  } catch {
    return emptyState();
  }
}

export function serialize(state: TasbeehState): string {
  return JSON.stringify(state);
}
