import { supabase } from "@/lib/supabase";
import { rtTyping } from "@/lib/rt";
import type { RealtimeChannel } from "@supabase/supabase-js";

/** إشارة «بيكتب» على قناة خاصة بكل مستخدم، عشان قايمة المحادثات تشوفها من غير ما تفتح كل محادثة. */
const out = new Map<string, RealtimeChannel>();

export function sendTypingTo(peer: string, me: string, typing: boolean) {
  rtTyping(peer, typing);
  let ch = out.get(peer);
  if (!ch) {
    ch = supabase.channel(`typing-to-${peer}`, { config: { private: true } });
    ch.subscribe();
    out.set(peer, ch);
  }
  void ch.send({ type: "broadcast", event: "typing", payload: { from: me, typing } });
}

export function listenTyping(me: string, cb: (from: string, typing: boolean) => void): () => void {
  const ch = supabase.channel(`typing-to-${me}`, { config: { private: true } })
    .on("broadcast", { event: "typing" }, ({ payload }) => {
      if (payload?.from) cb(String(payload.from), Boolean(payload.typing));
    })
    .subscribe();
  return () => { void supabase.removeChannel(ch); };
}
