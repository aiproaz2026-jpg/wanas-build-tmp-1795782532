import { useSyncExternalStore } from "react";

/** حالة التنزيلات الجارية (بايتات حقيقية من الـ download resumable) — بيعرضها DownloadBar. */
export type DlItem = {
  id: string;
  label: string;
  received: number;
  total: number; // -1 لو السيرفر ما بعتش الحجم
  status: "running" | "done" | "error" | "canceled";
  uri?: string;
  cancel?: () => void;
};

let items: DlItem[] = [];
const subs = new Set<() => void>();
const emit = () => { items = [...items]; subs.forEach((s) => s()); };

export function dlStart(item: DlItem) { items = items.filter((i) => i.id !== item.id).concat(item); emit(); }
export function dlUpdate(id: string, patch: Partial<DlItem>) {
  const it = items.find((i) => i.id === id);
  if (!it) return;
  Object.assign(it, patch);
  emit();
}
export function dlDismiss(id: string) { items = items.filter((i) => i.id !== id); emit(); }
export function useDownloads(): DlItem[] {
  return useSyncExternalStore(
    (cb) => { subs.add(cb); return () => { subs.delete(cb); }; },
    () => items,
  );
}
