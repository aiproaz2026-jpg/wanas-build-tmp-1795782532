import { View, Text, Platform } from "react-native";
import { kbMetrics, useKeyboardState, useKbMetrics } from "@/lib/keyboard-lift";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/**
 * شارة تشخيص صغيرة بتظهر بس في نسخة تجريبية (EXPO_PUBLIC_KB_DEBUG=1).
 * بتطبع أرقام الكيبورد على الشاشة عشان أي مستخدم يصوّرها ونعرف بنصلح على أرقام
 * جهازه هو، مش على تخمين. مش بتظهر في نسخة التسليم.
 */
export function KbDebugBadge() {
  const s = useKeyboardState();
  useKbMetrics();
  const insets = useSafeAreaInsets();
  if (process.env.EXPO_PUBLIC_KB_DEBUG !== "1") return null;
  const line1 = `kb ime=${s.raw} inset=${s.inset} rn=${s.rn} anim=${s.anim}`;
  const line2 = `lift=${s.lift} shrink=${s.shrink} win=${s.winH} fb=${s.fallback} safe=${Math.round(insets.bottom)} ${Platform.OS}`;
  // السطر الحاسم: موضع الشريط (cY) وحد الكيبورد (kT) وطريقة الرفع الحالية (mode)
  const line3 = `mode=${kbMetrics.mode} cY=${kbMetrics.composerY} cB=${kbMetrics.composerBottom} kT=${kbMetrics.keyboardTop}`;
  return (
    <View
      pointerEvents="none"
      style={{ position: "absolute", top: Math.max(insets.top, 8) + 52, left: 6, right: 6, zIndex: 9999 }}
    >
      <Text style={{ color: "#FFD54A", fontSize: 10, backgroundColor: "rgba(0,0,0,0.72)", paddingHorizontal: 6, paddingVertical: 2 }}>
        {line1}
      </Text>
      <Text style={{ color: "#FFD54A", fontSize: 10, backgroundColor: "rgba(0,0,0,0.72)", paddingHorizontal: 6, paddingVertical: 2 }}>
        {line2}
      </Text>
      <Text style={{ color: "#FFD54A", fontSize: 10, backgroundColor: "rgba(0,0,0,0.72)", paddingHorizontal: 6, paddingVertical: 2 }}>
        {line3}
      </Text>
    </View>
  );
}
