import { useEffect } from "react";
import { Alert, Platform } from "react-native";
import * as ScreenCapture from "expo-screen-capture";
import { supabase } from "@/lib/supabase";
import { loadMessageState } from "@/lib/chat-preferences";

const KEY = "wanas-chat-guard";

/**
 * حماية لقطة الشاشة للمحادثات الخاصة.
 * أندرويد: بنمنع اللقطة وتسجيل الشاشة وبنخفي المحتوى في قائمة التطبيقات الأخيرة (FLAG_SECURE).
 * iOS: النظام ما بيسمحش بالمنع، فبنكتفي بتنبيهك بعد ما حد يصوّر الشاشة. وده مش بيمنع حاجة، وكاميرا تانية أو جهاز تاني بيتخطّوا الحماية في الحالتين.
 * بتتفعّل لو المحادثة مقفولة أو قفل التطبيق شغال.
 */
export function ScreenGuard({ peerId }: { peerId?: string }) {
  useEffect(() => {
    if (Platform.OS === "web") return;
    let on = false;
    let sub: { remove: () => void } | null = null;
    (async () => {
      try {
        const { data } = await supabase.auth.getUser();
        const uid = data.user?.id;
        if (!uid) return;
        const st = await loadMessageState(uid);
        if (!(st.global.appLock || (peerId && st.conversations[peerId]?.locked))) return;
        on = true;
        if (Platform.OS === "android") await ScreenCapture.preventScreenCaptureAsync(KEY);
        else sub = ScreenCapture.addScreenshotListener(() => Alert.alert("لقطة شاشة", "اتصوّرت شاشة المحادثة دي. على iPhone مقدرناش نمنعها، بنبلّغك بس."));
      } catch { /* الحماية اختيارية: لو فشلت ما نكسرش الشاشة */ }
    })();
    return () => {
      sub?.remove();
      if (on && Platform.OS === "android") void ScreenCapture.allowScreenCaptureAsync(KEY).catch(() => undefined);
    };
  }, [peerId]);
  return null;
}
