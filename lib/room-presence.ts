import { useSyncExternalStore } from "react";

/** مين بيتكلم/مكتوم دلوقتي في غرفة الصوت (بتيجي من الـWebView) عشان شاشة المجلس تعرض حلقة الكلام وأيقونة الميكروفون المقفول. */
export type Presence = { speaking: string[]; muted: string[] };
const EMPTY: Presence = { speaking: [], muted: [] };
let current: Presence = EMPTY;
const listeners = new Set<() => void>();
export function setPresence(p: Presence) {
  const same = p.speaking.join() === current.speaking.join() && p.muted.join() === current.muted.join();
  if (same) return;
  current = p;
  listeners.forEach((l) => l());
}
export function clearPresence() { setPresence(EMPTY); }
export function usePresence(): Presence {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => current, () => EMPTY);
}
