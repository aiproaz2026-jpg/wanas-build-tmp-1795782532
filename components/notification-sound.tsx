import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { myId } from "@/lib/social";
import { lastUiSoundAt, playUiSound } from "@/lib/ui-sounds";

/**
 * صوت الإشعارات جوه التطبيق: لما يوصلك تنبيه وإنت فاتح ونس، بتسمع نغمة ونس
 * بدل ما تلاقي الجرس اتغيّر من غير ما تحس. لو صوت تاني اشتغل قبله بلحظة
 * (رسالة وصلت مثلًا) بنسيب صوت الرسالة هو اللي يتسمع، من غير تكرار.
 *
 * وضع الهدوء بيسكّت الاتنين، لأن الصوت بيتشغّل من نفس المحرك.
 */
export function NotificationSoundListener() {
  const [uid, setUid] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void myId()
      .then((id) => {
        if (alive) setUid(id);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!uid) return;
    const channel = supabase
      .channel(`wanas-notify-sound-${uid}-${Date.now()}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "notifications", filter: `recipient_id=eq.${uid}` },
        () => {
          if (Date.now() - lastUiSoundAt() < 900) return;
          playUiSound("notify");
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [uid]);

  return null;
}
