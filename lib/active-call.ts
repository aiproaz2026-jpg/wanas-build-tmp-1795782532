import { useSyncExternalStore } from "react";

/** المكالمة الشغّالة حاليًا — بتفضل شغالة حتى لو خرجت من شاشة المكالمة (نافذة عائمة). */
export type ActiveCall = {
  kind?: "call" | "council";
  room: string;
  name: string;
  video: boolean;
  minimized: boolean;
  startedAt: number;
  /** الطرف التاني في المكالمة (عشان نقدر نبلغه إن المكالمة خلصت) */
  peer?: string;
  /** أنا (صاحب الجهاز) */
  self?: string;
};

let current: ActiveCall | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function startActiveCall(call: Omit<ActiveCall, "minimized" | "startedAt">) {
  if (current?.room === call.room) {
    current = { ...current, minimized: false };
  } else {
    current = { ...call, minimized: false, startedAt: Date.now() };
  }
  emit();
}
export function setCallMinimized(minimized: boolean) {
  if (!current) return;
  current = { ...current, minimized };
  emit();
}
export function endActiveCall() {
  current = null;
  emit();
}
export function getActiveCall() {
  return current;
}
export function useActiveCall(): ActiveCall | null {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
    () => null,
  );
}
