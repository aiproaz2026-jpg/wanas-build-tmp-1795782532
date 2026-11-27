import React, { useCallback, useEffect, useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { Pressable } from "@/components/sound-pressable";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { isManualQuiet, setManualQuiet, silenceReasonNow } from "@/lib/focus";
import { setQuietMode } from "@/lib/push";

/** قمر هادئ في الشريط العلوي: ضغطة = تشغيل/إيقاف الهدوء، ضغطة طويلة = الإعدادات. بيظهر مضيء لما الإشعارات صامتة (يدوي/ليلي/صلاة). */
export function QuietMoon() {
  const router = useRouter();
  const [on, setOn] = useState(false);
  const refresh = useCallback(async () => { setOn((await silenceReasonNow()) !== null); }, []);
  useEffect(() => { void refresh(); const t = setInterval(() => void refresh(), 60000); return () => clearInterval(t); }, [refresh]);
  async function toggle() {
    const next = !(await isManualQuiet());
    await setManualQuiet(next);
    const { data } = await supabase.auth.getUser();
    if (data.user) await setQuietMode(data.user.id, next);
    await refresh();
  }
  return (
    <Pressable onPress={() => void toggle()} onLongPress={() => router.push("/quiet-mode")} hitSlop={6}
      accessibilityLabel="الوضع الهادئ" style={{ width: 34, height: 34, alignItems: "center", justifyContent: "center" }}>
      <Ionicons name={on ? "moon" : "moon-outline"} size={24} color={on ? colors.goldText : colors.text} />
    </Pressable>
  );
}
