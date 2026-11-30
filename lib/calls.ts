import { supabase } from "@/lib/supabase";

/** غرفة المكالمة لازم تكون واحدة للطرفين: ندمج المعرّفين بترتيب ثابت. */
export function callRoomId(a: string, b: string): string {
  return [a, b].sort().join("-");
}

export type CallMode = "audio" | "video";
export type CallSignal =
  | { type: "ring"; from: string; name: string; mode: CallMode }
  | { type: "accepted"; from: string }
  | { type: "rejected"; from: string; message?: boolean }
  | { type: "cancelled"; from: string }
  | { type: "ended"; from: string };

const channelName = (userId: string) => `wanas-calls-${userId}`;

/**
 * مستمع واحد لكل مستخدم على نفس السوكيت، وكل الشاشات بتتفرّع منه.
 * قبل كده شاشة المكالمة كانت بتعمل اشتراك تاني بنفس اسم القناة، ولما تقفل
 * (removeChannel) كانت بتقفل القناة كلها على السوكيت — فالمستمع العام بتاع
 * المكالمات الواردة كان بيموت بعد أول مكالمة، والرنين ما يوصلش تاني غير بعد
 * إعادة تشغيل التطبيق.
 */
type Hub = { ch: ReturnType<typeof supabase.channel>; subs: Set<(s: CallSignal) => void> };
const hubs = new Map<string, Hub>();

/** يسمع الإشارات الموجهة للمستخدم الحالي. يرجّع دالة إلغاء الاشتراك. */
export function listenCalls(myId: string, onSignal: (s: CallSignal) => void): () => void {
  let hub = hubs.get(myId);
  if (!hub) {
    const subs = new Set<(s: CallSignal) => void>();
    const ch = supabase
      .channel(channelName(myId))
      .on("broadcast", { event: "call" }, ({ payload }) => {
        const sig = payload as CallSignal;
        subs.forEach((fn) => {
          try {
            fn(sig);
          } catch {
            /* مش حرج */
          }
        });
      })
      .subscribe();
    hub = { ch, subs };
    hubs.set(myId, hub);
  }
  hub.subs.add(onSignal);
  return () => {
    const cur = hubs.get(myId);
    if (!cur) return;
    cur.subs.delete(onSignal);
    if (cur.subs.size === 0) {
      hubs.delete(myId);
      void supabase.removeChannel(cur.ch);
    }
  };
}

/**
 * قناة إرسال واحدة لكل طرف، بتفضل مفتوحة شوية بدل ما نعمل join/leave مع كل
 * إشارة (الرنين بيتبعت أكتر من مرة لحد ما الطرف التاني يرد).
 */
type Sender = { ch: ReturnType<typeof supabase.channel>; ready: Promise<boolean>; idle: ReturnType<typeof setTimeout> | null };
const senders = new Map<string, Sender>();
const SENDER_IDLE_MS = 120_000;

function dropSender(topic: string): void {
  const cur = senders.get(topic);
  if (!cur) return;
  senders.delete(topic);
  if (cur.idle) clearTimeout(cur.idle);
  void supabase.removeChannel(cur.ch);
}

function senderFor(topic: string): Sender {
  const existing = senders.get(topic);
  if (existing) {
    if (existing.idle) clearTimeout(existing.idle);
    existing.idle = setTimeout(() => dropSender(topic), SENDER_IDLE_MS);
    return existing;
  }
  const ch = supabase.channel(topic);
  const ready = new Promise<boolean>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => done(false), 5000);
    function done(ok: boolean) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(ok);
    }
    ch.subscribe((status) => {
      if (status === "SUBSCRIBED") done(true);
      else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") done(false);
    });
  });
  const sender: Sender = { ch, ready, idle: setTimeout(() => dropSender(topic), SENDER_IDLE_MS) };
  senders.set(topic, sender);
  return sender;
}

/** يبعت إشارة مكالمة للطرف التاني (Realtime Broadcast) — بترجع true لو الإرسال نجح. */
export async function sendCallSignal(toId: string, signal: CallSignal): Promise<boolean> {
  if (!toId) return false;
  const topic = channelName(toId);
  for (let attempt = 0; attempt < 2; attempt++) {
    const sender = senderFor(topic);
    const joined = await sender.ready;
    if (!joined) {
      dropSender(topic);
      continue;
    }
    try {
      const res = await sender.ch.send({ type: "broadcast", event: "call", payload: signal });
      if (res === "ok") return true;
    } catch {
      /* نحاول تاني بقناة جديدة */
    }
    dropSender(topic);
  }
  return false;
}

/** نقفل قنوات الإرسال (بعد ما المكالمة تخلص). */
export function releaseCallSenders(): void {
  for (const topic of Array.from(senders.keys())) dropSender(topic);
}

/**
 * إشعار «بيرن عليك» محفوظ: بيظهر كمكالمة فايتة/إشعار، وبيتحوّل لدفع (Expo/FCM)
 * للطرف التاني لو تطبيقه مقفول (trigger push على جدول notifications).
 */
export async function logCallNotification(fromId: string, toId: string, mode: CallMode, name?: string): Promise<void> {
  await supabase
    .from("notifications")
    .insert({
      recipient_id: toId,
      actor_id: fromId,
      kind: "call",
      title: name || "ونس",
      payload: { text: mode === "video" ? "بيعملك وش لوش" : "بيرن عليك", mode, from: fromId },
    })
    .then(() => undefined, () => undefined);
}
