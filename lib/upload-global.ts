import { useEffect, useState } from "react";

/** شريط رفع عام: أي رفع (صورة، فيديو، صوت، ملف) بيظهر بنسبته من أي شاشة. */
export type GlobalUpload = { id: number; percent: number };
let items: GlobalUpload[] = [];
/** وضع هادي: الرفع بيحصل عادي بس من غير شريط على الشاشة (مكالمة المساعد الصوتية مثلًا). */
let quiet = 0;
export function setUploadsQuiet(on: boolean): void {
  quiet = Math.max(0, quiet + (on ? 1 : -1));
  if (quiet === 0) emit();
}
let seq = 0;
const listeners = new Set<(s: GlobalUpload[]) => void>();
const emit = () => listeners.forEach((l) => l(items));

export function beginUpload(): number {
  const id = ++seq;
  if (quiet === 0) { items = [...items, { id, percent: 0 }]; emit(); }
  return id;
}
export function progressUpload(id: number, percent: number): void {
  items = items.map((i) => (i.id === id ? { ...i, percent: Math.max(0, Math.min(100, Math.round(percent))) } : i));
  emit();
}
export function endUpload(id: number): void {
  items = items.filter((i) => i.id !== id);
  emit();
}
export function useGlobalUploads(): GlobalUpload[] {
  const [v, setV] = useState<GlobalUpload[]>(items);
  useEffect(() => { listeners.add(setV); return () => { listeners.delete(setV); }; }, []);
  return v;
}
